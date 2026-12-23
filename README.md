# LiftLab (concept demo)

A geo lift testing tool for paid media, built by Zackary Cantor for the Jump 450 technical assessment.
It is a concept on synthetic data and is not a Jump 450 product.

- **Demo:** https://zackarycantor.github.io/liftlab/
- **Slides:** https://zackarycantor.github.io/liftlab/slides/

## What it does
Matches markets, plans a test where one channel goes dark per cell, reads the lift with synthetic control
(primary) and a Bayesian second read, and makes a cut, hold or scale call for each channel against a
breakeven set by the contribution margin locked at the Plan step. Each call moves its own channel's budget.
The Readout page is the shareable result. Sign-in is mocked and the role comes from the account: the demo
analyst account sees every client, and the Lumen & Oak account sees only that brand.

The Match step's market areas are approximate. Each US Census county (via us-atlas, Copyright 2013-2019
Michael Bostock, ISC license) joins the nearest of the 60 demo metros within about 150 miles. They are not
Nielsen DMA boundaries. `js/mapdata.js` is generated once from that file.

## How it is built
Static site, plain JavaScript, no build step. Both reads run in the browser in a Web Worker.
All data is synthetic, and the login, workspaces and platform connections are mocked.

## Run locally
```
node test/serve.js      # serves the site at http://127.0.0.1:5173
node test/check.js      # reads both demo workspaces and prints the results
```
