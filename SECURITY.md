# Security policy

Plugins run inside MavCraft, a ground control station that talks to aircraft, so we take reports seriously.

## Reporting

**Don't open a public issue** for anything that could be exploited. Use GitHub's [private vulnerability reporting](https://github.com/uavmatrix/mavcraft-plugins/security/advisories/new), or email **support@uavmatrix.com** with "Security" in the subject.

Include what the problem is, how to reproduce it, the plugin id and version if it is about a plugin, and your MavCraft version. We aim to reply within 3 working days.

## In scope

- A listed plugin that is malicious, leaks data, or misbehaves in flight.
- Ways to get a package into the store that wasn't built from its reviewed commit, or to get MavCraft to accept an unsigned or altered list or package.
- Weaknesses in this repository's workflows (for example, a pull request that can reach secrets).

Escapes from the plugin sandbox, or SDK calls that skip a permission check, are bugs in the app: report them to [uavmatrix/mavcraft](https://github.com/uavmatrix/mavcraft/security/advisories/new).

## What happens to a harmful plugin

Its id is added to `blocked.json`. MavCraft turns it off on every computer that reads the next list: plugins that can fly at once, others at the next disarm. We then contact the author.
