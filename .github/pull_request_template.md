## Plugin

- id:
- version:
- source repo, tag and commit:
- kind (pack, ui, driver, full access):

## Checklist

- [ ] `plugins/<id>/listing.json` points at a full 40-character commit SHA in my repo
- [ ] `mavcraft-plugin check` passes on that commit
- [ ] I tried it in MavCraft with a simulator (Plugins › Load from folder)
- [ ] It asks only for the permissions it needs, and `[net]` lists only the hosts it calls
- [ ] The licence in `plugin.toml` is the licence of the code
- [ ] Flying plugins (`flight.command`): a recording or log of a simulator test is linked below
- [ ] Full-access plugins: the code is open source, `build.sh <target>` builds each program, and no program is committed

Packs merge by themselves when the checks pass. Everything else waits for a maintainer's review.
