//! Raise, inspect and minimize COSMIC windows by their Wayland app_id.
//!
//! Usage:
//!   cosmic-raise [--contains] <app_id>               raise (or cycle) the app's windows
//!   cosmic-raise --is-focused [--contains] <app_id>  exit 0 if one of them has focus, 1 if not
//!   cosmic-raise --minimize-others                   minimize all but the focused window
//!   cosmic-raise --minimize-all                      minimize every window ("show desktop")
//!
//! `--contains` matches app_ids containing the text instead of equal to it.
//! The minimize commands act only on the workspace that holds the focused window.
//!
//! Exit codes: 0 ok, 1 not focused (`--is-focused`) or error, 2 usage,
//! 10 no window matches (so callers can launch the app instead).
//!
//! Timing: raising an app with one window takes ~2 ms. Anything that needs
//! window state (cycling several windows, `--is-focused`, minimizing) costs
//! ~300 ms, because COSMIC sends that state only with its next batched
//! toplevel-info update.

use cosmic_protocols::toplevel_info::v1::client::{
    zcosmic_toplevel_handle_v1::{self, ZcosmicToplevelHandleV1},
    zcosmic_toplevel_info_v1::{self, ZcosmicToplevelInfoV1},
};
use cosmic_protocols::toplevel_management::v1::client::zcosmic_toplevel_manager_v1::ZcosmicToplevelManagerV1;
use std::process::ExitCode;
use wayland_client::{
    Connection, Dispatch, EventQueue, Proxy, QueueHandle, delegate_noop, event_created_child,
    backend::ObjectId,
    globals::{GlobalListContents, registry_queue_init},
    protocol::{wl_registry, wl_seat::WlSeat},
};
use wayland_protocols::ext::foreign_toplevel_list::v1::client::{
    ext_foreign_toplevel_handle_v1::{self, ExtForeignToplevelHandleV1},
    ext_foreign_toplevel_list_v1::{self, ExtForeignToplevelListV1},
};
use wayland_protocols::ext::workspace::v1::client::{
    ext_workspace_group_handle_v1::ExtWorkspaceGroupHandleV1,
    ext_workspace_handle_v1::ExtWorkspaceHandleV1,
    ext_workspace_manager_v1::{self, ExtWorkspaceManagerV1},
};

const STATE_MINIMIZED: u32 = 1;
const STATE_ACTIVATED: u32 = 2;
const EXIT_NOT_FOCUSED: u8 = 1;
const EXIT_USAGE: u8 = 2;
const EXIT_NO_MATCH: u8 = 10;
const USAGE: &str = "Usage:
  cosmic-raise [--contains] <app_id>
  cosmic-raise --is-focused [--contains] <app_id>
  cosmic-raise --minimize-others
  cosmic-raise --minimize-all";

enum Command {
    Raise(Matcher),
    IsFocused(Matcher),
    Minimize { keep_focused: bool },
}

struct Matcher {
    app_id: String,
    contains: bool,
}

impl Matcher {
    fn matches(&self, app_id: &str) -> bool {
        if self.contains {
            app_id.contains(&self.app_id)
        } else {
            app_id == self.app_id
        }
    }
}

struct Toplevel {
    handle: ExtForeignToplevelHandleV1,
    app_id: String,
    closed: bool,
    cosmic: Option<ZcosmicToplevelHandleV1>,
    activated: bool,
    minimized: bool,
    workspaces: Vec<ObjectId>,
}

#[derive(Default)]
struct State {
    toplevels: Vec<Toplevel>,
    info_done: bool,
}

struct Session {
    queue: EventQueue<State>,
    qh: QueueHandle<State>,
    state: State,
    seat: WlSeat,
    info: ZcosmicToplevelInfoV1,
    manager: ZcosmicToplevelManagerV1,
}

impl Session {
    fn connect(with_workspaces: bool) -> Result<Self, Box<dyn std::error::Error>> {
        let conn = Connection::connect_to_env()?;
        let (globals, mut queue) = registry_queue_init::<State>(&conn)?;
        let qh = queue.handle();

        let seat: WlSeat = globals.bind(&qh, 1..=9, ())?;
        let _list: ExtForeignToplevelListV1 = globals.bind(&qh, 1..=1, ())?;
        // Workspace membership arrives only for workspaces this client knows
        // about, which takes the ext-workspace manager and toplevel-info v3.
        let info: ZcosmicToplevelInfoV1 = if with_workspaces {
            let _ws: ExtWorkspaceManagerV1 = globals.bind(&qh, 1..=1, ())?;
            globals.bind(&qh, 3..=3, ())?
        } else {
            globals.bind(&qh, 2..=3, ())?
        };
        let manager: ZcosmicToplevelManagerV1 = globals.bind(&qh, 1..=4, ())?;

        let mut state = State::default();
        // The list announces every window and its app_id (and the workspace
        // manager every workspace) in the first roundtrip.
        queue.roundtrip(&mut state)?;
        Ok(Self { queue, qh, state, seat, info, manager })
    }

    fn live(&self) -> impl Iterator<Item = usize> + '_ {
        self.state.toplevels.iter().enumerate().filter(|(_, t)| !t.closed).map(|(i, _)| i)
    }

    /// Request COSMIC handles (needed to activate or minimize) for these windows.
    fn fetch_cosmic(&mut self, indices: &[usize]) {
        for &i in indices {
            let t = &mut self.state.toplevels[i];
            t.cosmic = Some(self.info.get_cosmic_toplevel(&t.handle, &self.qh, ()));
        }
    }

    /// Wait for the compositor's batched update that carries window state.
    fn wait_state(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        // Safety net in case the compositor never sends `done`.
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(2));
            std::process::exit(1);
        });
        self.state.info_done = false;
        while !self.state.info_done {
            self.queue.blocking_dispatch(&mut self.state)?;
        }
        Ok(())
    }

    fn flush(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        self.queue.roundtrip(&mut self.state)?;
        Ok(())
    }
}

fn main() -> ExitCode {
    let Some(command) = parse_args(std::env::args().skip(1).collect()) else {
        eprintln!("{USAGE}");
        return ExitCode::from(EXIT_USAGE);
    };
    let result = match command {
        Command::Raise(m) => raise(&m),
        Command::IsFocused(m) => is_focused(&m),
        Command::Minimize { keep_focused } => minimize(keep_focused),
    };
    match result {
        Ok(code) => code,
        Err(e) => {
            eprintln!("cosmic-raise: {e}");
            ExitCode::FAILURE
        }
    }
}

fn parse_args(args: Vec<String>) -> Option<Command> {
    let mut contains = false;
    let mut focused = false;
    let mut app_id = None;
    for arg in args {
        match arg.as_str() {
            "--minimize-others" | "--minimize-all" if app_id.is_none() && !contains && !focused => {
                return Some(Command::Minimize { keep_focused: arg == "--minimize-others" });
            }
            "--contains" => contains = true,
            "--is-focused" => focused = true,
            s if s.starts_with('-') || app_id.is_some() => return None,
            _ => app_id = Some(arg),
        }
    }
    let m = Matcher { app_id: app_id?, contains };
    Some(if focused { Command::IsFocused(m) } else { Command::Raise(m) })
}

fn matching(s: &Session, m: &Matcher) -> Vec<usize> {
    s.live().filter(|&i| m.matches(&s.state.toplevels[i].app_id)).collect()
}

fn raise(m: &Matcher) -> Result<ExitCode, Box<dyn std::error::Error>> {
    let mut s = Session::connect(false)?;
    let matches = matching(&s, m);
    if matches.is_empty() {
        return Ok(ExitCode::from(EXIT_NO_MATCH));
    }
    s.fetch_cosmic(&matches);
    // Focus state is needed only to cycle through several windows.
    let target = if matches.len() == 1 {
        matches[0]
    } else {
        s.wait_state()?;
        match matches.iter().position(|&i| s.state.toplevels[i].activated) {
            Some(pos) => matches[(pos + 1) % matches.len()],
            None => matches[0],
        }
    };
    if let Some(cosmic) = &s.state.toplevels[target].cosmic {
        s.manager.activate(cosmic, &s.seat);
    }
    s.flush()?;
    Ok(ExitCode::SUCCESS)
}

fn is_focused(m: &Matcher) -> Result<ExitCode, Box<dyn std::error::Error>> {
    let mut s = Session::connect(false)?;
    let matches = matching(&s, m);
    if matches.is_empty() {
        return Ok(ExitCode::from(EXIT_NO_MATCH));
    }
    s.fetch_cosmic(&matches);
    s.wait_state()?;
    let focused = matches.iter().any(|&i| s.state.toplevels[i].activated);
    Ok(ExitCode::from(if focused { 0 } else { EXIT_NOT_FOCUSED }))
}

/// Minimize the windows on the focused window's workspace, optionally sparing
/// the focused one. Does nothing when no window has focus.
fn minimize(keep_focused: bool) -> Result<ExitCode, Box<dyn std::error::Error>> {
    let mut s = Session::connect(true)?;
    let all: Vec<usize> = s.live().collect();
    s.fetch_cosmic(&all);
    s.wait_state()?;

    let toplevels = &s.state.toplevels;
    let Some(focused) = all.iter().copied().find(|&i| toplevels[i].activated) else {
        return Ok(ExitCode::SUCCESS);
    };
    let workspaces = &toplevels[focused].workspaces;
    for &i in &all {
        let t = &toplevels[i];
        let same_workspace = t.workspaces.iter().any(|w| workspaces.contains(w));
        if t.minimized || !same_workspace || (keep_focused && i == focused) {
            continue;
        }
        if let Some(cosmic) = &t.cosmic {
            s.manager.set_minimized(cosmic);
        }
    }
    s.flush()?;
    Ok(ExitCode::SUCCESS)
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for State {
    fn event(
        _: &mut Self,
        _: &wl_registry::WlRegistry,
        _: wl_registry::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ExtForeignToplevelListV1, ()> for State {
    fn event(
        state: &mut Self,
        _: &ExtForeignToplevelListV1,
        event: ext_foreign_toplevel_list_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let ext_foreign_toplevel_list_v1::Event::Toplevel { toplevel } = event {
            state.toplevels.push(Toplevel {
                handle: toplevel,
                app_id: String::new(),
                closed: false,
                cosmic: None,
                activated: false,
                minimized: false,
                workspaces: Vec::new(),
            });
        }
    }

    event_created_child!(State, ExtForeignToplevelListV1, [
        ext_foreign_toplevel_list_v1::EVT_TOPLEVEL_OPCODE => (ExtForeignToplevelHandleV1, ()),
    ]);
}

impl Dispatch<ExtForeignToplevelHandleV1, ()> for State {
    fn event(
        state: &mut Self,
        handle: &ExtForeignToplevelHandleV1,
        event: ext_foreign_toplevel_handle_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let Some(t) = state.toplevels.iter_mut().find(|t| &t.handle == handle) else {
            return;
        };
        match event {
            ext_foreign_toplevel_handle_v1::Event::AppId { app_id } => t.app_id = app_id,
            ext_foreign_toplevel_handle_v1::Event::Closed => t.closed = true,
            _ => {}
        }
    }
}

impl Dispatch<ZcosmicToplevelInfoV1, ()> for State {
    fn event(
        state: &mut Self,
        _: &ZcosmicToplevelInfoV1,
        event: zcosmic_toplevel_info_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let zcosmic_toplevel_info_v1::Event::Done = event {
            state.info_done = true;
        }
    }

    event_created_child!(State, ZcosmicToplevelInfoV1, [
        zcosmic_toplevel_info_v1::EVT_TOPLEVEL_OPCODE => (ZcosmicToplevelHandleV1, ()),
    ]);
}

impl Dispatch<ZcosmicToplevelHandleV1, ()> for State {
    fn event(
        state: &mut Self,
        handle: &ZcosmicToplevelHandleV1,
        event: zcosmic_toplevel_handle_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let Some(t) = state.toplevels.iter_mut().find(|t| t.cosmic.as_ref() == Some(handle)) else {
            return;
        };
        match event {
            zcosmic_toplevel_handle_v1::Event::State { state: raw } => {
                let flags: Vec<u32> = raw
                    .chunks_exact(4)
                    .map(|c| u32::from_ne_bytes([c[0], c[1], c[2], c[3]]))
                    .collect();
                t.activated = flags.contains(&STATE_ACTIVATED);
                t.minimized = flags.contains(&STATE_MINIMIZED);
            }
            zcosmic_toplevel_handle_v1::Event::ExtWorkspaceEnter { workspace } => {
                t.workspaces.push(workspace.id());
            }
            zcosmic_toplevel_handle_v1::Event::ExtWorkspaceLeave { workspace } => {
                t.workspaces.retain(|w| *w != workspace.id());
            }
            _ => {}
        }
    }
}

impl Dispatch<ExtWorkspaceManagerV1, ()> for State {
    fn event(
        _: &mut Self,
        _: &ExtWorkspaceManagerV1,
        _: ext_workspace_manager_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }

    event_created_child!(State, ExtWorkspaceManagerV1, [
        ext_workspace_manager_v1::EVT_WORKSPACE_GROUP_OPCODE => (ExtWorkspaceGroupHandleV1, ()),
        ext_workspace_manager_v1::EVT_WORKSPACE_OPCODE => (ExtWorkspaceHandleV1, ()),
    ]);
}

delegate_noop!(State: ignore WlSeat);
delegate_noop!(State: ignore ZcosmicToplevelManagerV1);
delegate_noop!(State: ignore ExtWorkspaceGroupHandleV1);
delegate_noop!(State: ignore ExtWorkspaceHandleV1);
