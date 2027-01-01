# paseo-orbit

A Paseo plugin. Layout and development: `README.md`, "Develop". Needs Node 24.

## Checks

Run before a pull request; CI (`.github/workflows/test.yml`) runs the same on it.

```sh
npm ci
npm test
npm run typecheck
```

`client/vendor/` is generated, never edited: after changing the drawing, run `npm run frame` (`frame.js`); `scene.js` comes from `npm run vendor` (`README.md`, "Develop").
