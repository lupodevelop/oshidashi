# Oshidashi

A box-pushing duel in the browser: you and Oshi, a 433K-parameter transformer, play the same
Boxoban level side by side, and the first to solve it wins. Oshi picks each move from one forward
pass, with no search, and runs in WebAssembly through onnxruntime-web.

On 1000 unseen levels per set (120-move limit) Oshi solves 80.9% of medium and 59.4% of hard
levels, and 87.6% and 67.4% when moves back into an already visited position are skipped, as in
the duel.

## Run locally

```sh
npm ci
npm run dev
npm test
```

## Credits

Levels from [Boxoban](https://github.com/google-deepmind/boxoban-levels) by DeepMind, Apache-2.0.
Code and model weights are released under the Apache License 2.0.
