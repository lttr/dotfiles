//! Raise (focus) a COSMIC window by its Wayland app_id.
//!
//! Usage: cosmic-raise <app_id>
//!
//! - No matching window: exits 10 (so callers can launch the app instead).
//! - One match: activates it immediately (~2 ms).
//! - Several matches: if one of them is focused, activates the next one (cycles
//!   through the app's windows), else the first. Costs ~300 ms, because COSMIC
//!   sends focus state only with its next batched toplevel-info update.
//!
//! Fast replacement for `cosmic-ext-window-helper activate "app_id = '...'"`,
//! which spends ~0.3 s starting Python and syncing state on every call.

use cosmic_protocols::toplevel_info::v1::client::{
    zcosmic_toplevel_handle_v1::{self, ZcosmicToplevelHandleV1},
    zcosmic_toplevel_info_v1::{self, ZcosmicToplevelInfoV1},
};
use cosmic_protocols::toplevel_management::v1::client::zcosmic_toplevel_manager_v1::ZcosmicToplevelManagerV1;
use std::process::ExitCode;
use wayland_client::{
    Connection, Dispatch, QueueHandle, delegate_noop, event_created_child,
    globals::{GlobalListContents, registry_queue_init},
    protocol::{wl_registry, wl_seat::WlSeat},
};
use wayland_protocols::ext::foreign_toplevel_list::v1::client::{
    ext_foreign_toplevel_handle_v1::{self, ExtForeignToplevelHandleV1},
    ext_foreign_toplevel_list_v1::{self, ExtForeignToplevelListV1},
};

const STATE_ACTIVATED: u32 = 2;
const EXIT_NO_MATCH: u8 = 10;

struct Toplevel {
    handle: ExtForeignToplevelHandleV1,
    app_id: String,
    closed: bool,
    cosmic: Option<ZcosmicToplevelHandleV1>,
    activated: bool,
}

#[derive(Default)]
struct State {
    toplevels: Vec<Toplevel>,
    info_done: bool,
}

fn main() -> ExitCode {
    let Some(app_id) = std::env::args().nth(1) else {
        eprintln!("Usage: cosmic-raise <app_id>");
        return ExitCode::from(2);
    };
    match run(&app_id) {
        Ok(code) => code,
        Err(e) => {
            eprintln!("cosmic-raise: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run(app_id: &str) -> Result<ExitCode, Box<dyn std::error::Error>> {
    let conn = Connection::connect_to_env()?;
    let (globals, mut queue) = registry_queue_init::<State>(&conn)?;
    let qh = queue.handle();

    let seat: WlSeat = globals.bind(&qh, 1..=9, ())?;
    let _list: ExtForeignToplevelListV1 = globals.bind(&qh, 1..=1, ())?;
    let info: ZcosmicToplevelInfoV1 = globals.bind(&qh, 2..=3, ())?;
    let manager: ZcosmicToplevelManagerV1 = globals.bind(&qh, 1..=4, ())?;

    let mut state = State::default();
    // 1st roundtrip: the list announces every window and its app_id.
    queue.roundtrip(&mut state)?;

    let matches: Vec<usize> = state
        .toplevels
        .iter()
        .enumerate()
        .filter(|(_, t)| !t.closed && t.app_id == app_id)
        .map(|(i, _)| i)
        .collect();
    if matches.is_empty() {
        return Ok(ExitCode::from(EXIT_NO_MATCH));
    }

    // Fetch COSMIC handles (needed to activate). Focus state for them arrives
    // only with the compositor's next batched update (~300 ms), so wait for it
    // only when there are several windows to cycle through.
    for &i in &matches {
        let t = &mut state.toplevels[i];
        t.cosmic = Some(info.get_cosmic_toplevel(&t.handle, &qh, ()));
    }
    let target = if matches.len() == 1 {
        matches[0]
    } else {
        // Safety net in case the compositor never sends `done`.
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(2));
            std::process::exit(1);
        });
        state.info_done = false;
        while !state.info_done {
            queue.blocking_dispatch(&mut state)?;
        }
        match matches.iter().position(|&i| state.toplevels[i].activated) {
            Some(pos) => matches[(pos + 1) % matches.len()],
            None => matches[0],
        }
    };
    if let Some(cosmic) = &state.toplevels[target].cosmic {
        manager.activate(cosmic, &seat);
    }
    queue.roundtrip(&mut state)?;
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
        if let zcosmic_toplevel_handle_v1::Event::State { state: raw } = event {
            if let Some(t) = state.toplevels.iter_mut().find(|t| t.cosmic.as_ref() == Some(handle)) {
                t.activated = raw
                    .chunks_exact(4)
                    .any(|c| u32::from_ne_bytes([c[0], c[1], c[2], c[3]]) == STATE_ACTIVATED);
            }
        }
    }
}

delegate_noop!(State: ignore WlSeat);
delegate_noop!(State: ignore ZcosmicToplevelManagerV1);

