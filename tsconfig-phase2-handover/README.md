# TSConfig cleanup, phase 2: working files

Scripts and data used while working on https://github.com/Expensify/App/issues/99287. This branch is a place to keep them. It is not meant to be merged.

Run everything from the root of an App checkout with `node_modules` installed. To use a file from another branch without checking this one out:

```sh
git show fork-ck/feature/tsconfig-phase2-99287/handover-tools:tsconfig-phase2-handover/step-3/graph.mjs > /tmp/graph.mjs
```

Delete the `*.tsbuildinfo` files before measuring anything with `tsc`: TypeScript 7's `--build` can serve stale results after a `.d.ts` change.

## `step-3/`: the `.web` renames

Needed until the renames PR merges. New bare web-only files land on `main` every week, so both scripts are re-run after each merge of `main`.

- **`analyze.mjs`** finds rename candidates. It takes the native program's errors from before the renames (the output of `npx tsc -p tsconfig.app.native.json` on the step 2 branch) and an output directory:

    ```sh
    node analyze.mjs /tmp/native-before.txt /tmp/analysis
    ```

    It lists bare files with a `.native` sibling (or both `.ios` and `.android`), web-only helpers that only web code imports, and files native reaches only through `import type`. It misses two cases: a helper whose only importer is already a `.web` file, and a file native imports only as a type. Check its result against `graph.mjs`.

- **`graph.mjs`** builds the import graph from `index.js` with native resolution (`.ios` or `.android`, then `.native`, then the bare file) and writes what each platform reaches:

    ```sh
    node graph.mjs /tmp/graph
    ```

    On the renames branch it has to report no unresolved import and no `.web` file reached.

- **`renames-all-step3.txt`** is the list of the 229 renames in the PR.

## `steps-4-8/`: the errors left after the renames

- **`classification.tsv`** has one row for each of the 650 native errors left after step 3 (measured 2026-12-08), with the step that removes it. Filter on the first column to get a step's file list.

    | Bucket | Errors | Files |
    | --- | --- | --- |
    | `step4` | 103 | 69 |
    | `step5` | 135 | 77 |
    | `step6` | 158 | 60 |
    | `step7` | 114 | 17 |
    | `step8` | 125 | 46 |
    | `left-bare` | 15 | 3 |

    Columns: `named_in_issue` says the file is named in that step's issue; `hand` marks rows classified by hand instead of by a rule; `reach(ios,android)` says which platforms load the file (`IA` both, `--` neither); `why` is the reason for the bucket. The line numbers are from 2026-12-06 and drift as `main` moves, so match on file and error code.

- **`classify.mjs`**, **`filetable.mjs`** and **`manual-overrides.tsv`** are how the table was produced, kept as a reference for the rules. They read `native-reach.json` (from `graph.mjs`) and `step3-native.txt` (the native program's errors on the renames branch) from their own directory. Their output uses `unowned` and `renamed-excluded` where the table says `step6` and `left-bare`.

Re-measure at the start of each step: the counts move with `main`.

## `step-13/`: type-checking Jest with the files it runs

- **`probe-tsconfig-browser.json`** is the Jest program with the resolution Jest really uses. Copy it to the repo root under a temporary name, run it, and delete it:

    ```sh
    cp probe-tsconfig-browser.json ./tsconfig.jestprobe.json
    npx tsc -p tsconfig.jestprobe.json --noEmit > /tmp/jest-probe.txt
    npx tsc -p tsconfig.app.native.json --noEmit > /tmp/native.txt
    rm tsconfig.jestprobe.json
    ```

- **`split.mjs`** splits the probe's errors into native-baseline errors in `src`, other `src` errors, and test files:

    ```sh
    node split.mjs /tmp/jest-probe.txt /tmp/native.txt
    ```

- **`split-browser.txt`** is its output on the renames branch on 2026-12-07: 204 errors, 76 of them in 17 test files.
