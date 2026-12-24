# Verification

The browser smoke check covered immediate clipboard scanning, dropped files, file and folder pickers, ZIPs, a public GitHub blob link, a report opened in a separate browser context, and a 390-pixel viewport. Local input checks also confirmed that scans did not call the scan API. The rule corpus produced an AVOID verdict for the incident-pattern sample and cited a file or line for each finding.

## Reference benchmark

Each [Anthropic example manifest](https://github.com/anthropics/skills/tree/main/skills) was pasted into Chromium. Measurements run from dispatching the paste event to the verdict becoming visible. The benchmark covers the manifest of each skill.

| Manifest | Verdict | Time |
| --- | --- | ---: |
| algorithmic-art | BENIGN | 66 ms |
| brand-guidelines | BENIGN | 44 ms |
| canvas-design | BENIGN | 25 ms |
| doc-coauthoring | BENIGN | 42 ms |
| frontend-design | BENIGN | 54 ms |
| internal-comms | BENIGN | 42 ms |
| skill-creator | BENIGN | 67 ms |
| slack-gif-creator | BENIGN | 33 ms |
| theme-factory | BENIGN | 16 ms |
| web-artifacts-builder | BENIGN | 17 ms |

Public GitHub folder, monorepo and loose-file scans streamed their first file in 420–488 ms. The monorepo returned 12 selectable skill reports in 1.83 seconds. The missing-repository request returned the fallback text. These are Cloud preview measurements. A cold Akash deployment still needs its own benchmark.

The production landing page scored 100 for accessibility in both Lighthouse runs. Performance scored 89 and 99 on the same build.

[View the scan demo](demo.gif).
