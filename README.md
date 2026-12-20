# Focus Witness

Which order opens when you close a dialog and press Enter again?

In the dispatch desk demo you open **elm**. While the dialog is open, a list refresh reuses the button for **oak**. Restoring focus to the original button satisfies a DOM identity check. The next Enter opens the wrong order.

[Open the single-file fixture](./orders.html) locally in Chrome. Select **View elm**, press **Escape**, then **Enter**. With the default settings you get oak. Switch to **Match order ID** and repeat to get elm. No server or account is involved.

## Results

Each cell shows the action triggered by the next Enter. The expected outcome is a product choice for this fictional desk. If elm goes away or becomes disabled, the safe destination here is **All orders**.

| Change behind the dialog | Original button | First row | Match order ID | Expected |
| --- | --- | --- | --- | --- |
| No change | elm | ash | elm | elm |
| Replace buttons | none | ash | elm | elm |
| Recycle rows | **oak** | elm | elm | elm |
| Remove selected | none | ash | all | all |
| Disable selected | none | ash | all | all |

The first-row shortcut passes the recycling example by coincidence. The unchanged-list control catches it. Checking only whether a button has focus would also miss several failures.

[The recorded traces](./observations.json) cover five changes, three return strategies and two closure paths. Each run opens elm with Enter, confirms focus on Close, then uses Escape or activates Close with Enter. Playwright waits two frames, reads the active element and presses Enter again. The check compares both focus and the actual activation log with a separate expectation table. Sixteen deliberately incorrect outcomes among 30 runs make it possible to catch a test rig that silently stops reproducing the bug.

## Verify locally

Use Node.js 22.13 or newer and npm. Installation fetches the locked dependencies. The checks run locally without API keys or a hosted model.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
```

This checks the [saved receipt](./evidence/row.receipt.json) and [citation](./evidence/cite.txt) with Knolo CLI 6.2.11. It mounts the [V5 image](./evidence/focus.v5) over stdio with @knolo/mcp 0.2.4, compares all five notes with the trace file, checks a no-hit query and repeats the search for `row recycling`. It requires exactly one match and compares its object ID and excerpt range with the receipt.

For the behavioral test and a rebuild, install desktop Chrome separately. The fixture runs offline in a fresh browser context. The checked-in baseline was captured on macOS with Chrome 159 and Node 26.

```sh
npm test
npm run build
```

The build reruns the browser cases and checks them against the committed observations. It uses @knolo/box 0.1.2 with an isolated temporary home and only five generated notes. It exports a fresh receipt and checks the image against the [saved pin](./evidence/pin.json). Outputs go into `rebuilt/`. Receipt IDs and timestamps may change.

## Read the evidence

For the raw [verification](./evidence/verify.txt) and [citation](./evidence/cite.txt) run these commands after installation.

```sh
./node_modules/.bin/knolo receipt verify evidence/row.receipt.json --pack evidence/focus.v5
./node_modules/.bin/knolo receipt cite evidence/row.receipt.json --pack evidence/focus.v5
```

| Image pin | Value |
| --- | --- |
| sha256 | `2f4a9d3b5a54a4004452491deb1e603c5201897b76d8aa2d6d8a601a98113f91` |
| stateRoot | `sha256-e1e9185437c3b6f96abd4f3e8ce49ec02dd95f4daa3cf5bd8919d8bd7b36cc99` |

A receipt establishes integrity of the saved lookup. The browser replay tests the behavior. For a different app, define its fallback action first, exercise a real refresh while the dialog is open, then check which business record actually receives the next action. Browser engines and assistive technology may behave differently.

All orders and events are synthetic. The code, fixture, observations and pack are available under [Apache-2.0](./LICENSE). This example follows the Knolo [pack sharing](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) and [receipt bundle](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md) guides.
