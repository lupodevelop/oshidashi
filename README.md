# Oshidashi

A box-pushing duel in the browser: you and Oshi, a 433K-parameter transformer, play the same
Boxoban level side by side, and the first to solve it wins. Oshi picks each move from one forward
pass, with no search, and runs in WebAssembly through onnxruntime-web.

On 1000 unseen levels per set (120-move limit) Oshi v0.2 solves 83.2% of medium and 61.6% of hard
levels, with no hand-written move filters. Oshi v0.1 (80.9% and 59.4%) is still selectable.

## Run locally

```sh
npm ci
npm run dev
npm test
```

## Credits

Levels from [Boxoban](https://github.com/google-deepmind/boxoban-levels) by DeepMind, Apache-2.0.
Code and model weights are released under the Apache License 2.0.
