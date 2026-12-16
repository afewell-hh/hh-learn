# DRAFT: 26.05 ESLAG pathway copy for future R2 lab image (#554)

**Do not merge before R2 student acceptance.** R1 (MCLAG on leaf-01/02) remains the live student image; `main` is its reference copy. Do not trigger content sync from this branch.

## Provisional names (unresolved until labapp #601 has a branch/PR)

| R1 | R2 draft | Status |
|---|---|---|
| `server-01--mclag--leaf-01--leaf-02` | `server-01--eslag--leaf-01--leaf-02` | pattern follows existing `server-05--eslag--leaf-03--leaf-04`; confirm vs #601 |
| `server-02--mclag--leaf-01--leaf-02` | `server-02--eslag--leaf-01--leaf-02` | same |
| `leaf-01--mclag-domain--leaf-02` | removed (no domain connection) | confirm vs #601 |
| switch group `mclag-1` | `eslag-2` | **guess**; leaf-03/04 keeps `eslag-1` |
| switch DESCR `VS-01 MCLAG 1` | `VS-01 ESLAG 1` | confirm vs live `kubectl get switches` |
| Agent VERSION `v0.96.2` / `v0.87.4` | `v0.144.1` | from pinned Fabric version; confirm vs live agent |
| leaf-01/02 server ports (`E1/5`) | unchanged | TODO confirm vs #601 wiring |

## Inventory (files changed)

- `fabric-operations-welcome`: switch/server listings, group name, "MCLAG" prose and answer key.
- `fabric-operations-how-it-works`: Agent tables, version note.
- `fabric-operations-vpc-provisioning`: Agent table.
- `fabric-operations-vpc-attachments`: listings, connection names, VPCAttachment YAML, MCLAG concept section merged into ESLAG, decision tree, reconciliation text.
- `fabric-operations-connectivity-validation`: attachment list, verify commands, success criteria, Agent table, troubleshooting snippets.
- `fabric-operations-events-status`: Agent tables and sample versions, example attachment row.
- `fabric-operations-mastering-interfaces`: switch/connection listings and the `server-01` type answer (`mclag` -> `eslag`).
- `fabric-operations-foundations-recap`: connection types list.
- `lab-validation/dependency-manifest.yaml`: attachment connection name and notes.

Checked and needing no change: all `quiz.json` files (no MCLAG/version/BGP-count assertions), `docs/examples/.../diagnosis-lab/quiz.json`, `hotlab/proof-501/guest/40-checks.sh`, `content/pathways`, `content/courses`. The only BGP-neighbor addresses in lessons (`172.30.128.x`) and APPLIEDG/CURRENTG columns are generation counters, not session counts; no lesson asserts a numeric BGP session total. Not touched: `accessing-the-hedgehog-virtual-ai-data-center` (R1 student instructions), `lab-validation/reports/*` (historical R1 record), `lab-wiring/*`, `hotlab/*`.

## TODO: requires live observation on an R2 clone (not fabricated)

All sample outputs above are provisional edits of R1 outputs, not observed R2 results: group name, DESCR text, AGE/generation numbers, Agent VERSION, `describe` output, and the `grep -A 5 "eslag:"` Connection check for server-01.

## Smallest live slice to run on R2

1. Discovery: `kubectl get switches/servers/connections` (confirm names, group, DESCR, version in the table above).
2. Create `webapp-prod` VPC (static `web-servers` 10.10.10.0/24 VLAN 1010, DHCP `worker-nodes` 10.10.20.0/24 VLAN 1020).
3. VPCAttachments for server-01 (`server-01--eslag--leaf-01--leaf-02`) and server-05; check APPLIEDG == CURRENTG on leaf-01..04.
4. Tagged gateway ping from server-01 (`bond0.1010`, 10.10.10.1) per connectivity-validation.
5. Decommission: delete attachments then VPC, poll convergence on leaf-01..04.
6. Stop/start the VM and re-check agents.
