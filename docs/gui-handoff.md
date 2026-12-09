# GUI configuration handoff

The live app already has the catalog, ticket workspace, CLI, read-only topology, connection probes, and handover. The next milestone is a visual configuration panel for the existing tickets. The topology editor is a subsequent sandbox milestone.

## First implementation

- Add a `Konfigurasi` entry beside the existing CLI. Support selecting the router or PC A/B and returning to the terminal without losing the active ticket. Keep tickets, probes, and keyboard navigation within reach on mobile.
- Start with RouterOS on the NAT ticket as an end-to-end slice. Expose the source subnet/outgoing interface, draft validation, diff, explicit apply, and undo. Continue with interfaces and IPv4 prefix, static/default routes, DNS per PC, and the remaining Cisco IOS XE and Huawei AR profiles. Display vendor-specific NAT/ACL details when applicable.
- Keep a single configuration state. Extract typed changes from existing engine helpers and reuse them from the GUI and CLI adapters. Validate scenario permissions, profile capabilities, and the expected session revision in the worker. Apply atomically. Unsupported or stale operations leave state intact.
- Save a checkpoint before successful edits so undo restores actual state. Compare and render probe evidence by revision. Preserve alpha IndexedDB attempts. Any GUI read-only incident, including upstream escalation, must also reject writes at the engine boundary.
- Acceptance for NAT. From the same failing ticket, fix NAT in the form, verify the CLI reflects it and both PCs pass IP, DNS, and web. Undo restores the failure. Repair via CLI and verify the form refreshes. Repeat on all three profiles before claiming multivendor GUI coverage.
- Preserve functional CLI cases. Add focused unit and Playwright coverage for GUI/CLI equivalence, invalid input, stale edits, undo, read-only policy, and keyboard access.

## Later sandbox milestone

Model devices, ports, and links separately from screen coordinates. Start with one router, client PCs, and the simulated ISP/service. Link state must drive probes. Provide port selection for keyboard and touch as well as drag-and-drop. Keep saved sandbox projects separate from scored tickets. Extend to switches, VLANs, and multiple routers once their forwarding model is ready.
