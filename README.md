# Portfolio Manager

Personal investment portfolio tracker (React + Supabase), deployed on Netlify.

## How it's built

The app is compiled **before** it's deployed instead of in the browser on every visit.
`npm run build` produces `dist/`:

- `src/app.jsx` (the app) and the libraries (React, Chart.js, Supabase) bundled into one minified JS file
- only the Tailwind CSS the app actually uses, as a small CSS file
- `dist/index.html` pointing at both

File names in `dist/assets/` contain a content hash, so browsers cache them for a year and
fetch a new copy automatically after every change.

## Project layout

| Path | What it is |
| --- | --- |
| `src/app.jsx` | All application code. **This is the file to edit.** |
| `index.html` | Page shell: head, base styles, loading animation. The build inserts the CSS and JS links at the `BUILD:` markers. |
| `src/vendor.js` | Loads the libraries and exposes them as globals (`React`, `ReactDOM`, `Chart`, `ChartDataLabels`, `supabase`) |
| `src/main.js` | Build entry point (libraries, then the app) |
| `tailwind.config.cjs` | Tailwind settings (dark mode via the `dark` class) |
| `scripts/build.mjs` | Build script |
| `scripts/preview.mjs` | Local server for trying a build |
| `netlify-functions/` | Netlify function used as a CORS proxy (unchanged) |
| `netlify.toml` | Tells Netlify to run `npm run build` and publish `dist/` |

## Deploying

Commit and push to `main`. Netlify installs the pinned packages from `package-lock.json`,
runs `npm run build` and publishes `dist/`. If a build ever fails, Netlify keeps the
previous version of the site live.

## Building locally (optional, needs Node.js 20+)

```bash
npm install
npm run build      # creates dist/
npm run preview    # serves dist/ at http://localhost:8080
```

`dist/index.html` can also be opened straight from disk.
Note: the root `index.html` is now only a template, so opening it directly shows the loader and nothing else.

## Library versions

Pinned in `package.json`. To update one, e.g. Supabase: `npm install @supabase/supabase-js@<version>`,
then build and check the app before pushing.
