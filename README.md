# Balance Point

Balance Point is a five-round silhouette game for [balance.satos.cc](https://balance.satos.cc/). Daily mode uses the same UTC date and shapes for everyone. Unlimited mode shuffles a deck and keeps its own best score. The game runs in the browser, with no build step or backend.

## Run locally

From the Balance Point repository root, start a static server and open [localhost:8765](http://127.0.0.1:8765/).

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory public
```

Move the stand by tapping, dragging, or pressing Left/Right. The tip follows the lowest edge of the silhouette. Hold Shift for larger steps. Enter locks the stand, then advances once the score appears. Turn on sound for movement ticks and lock-in feedback. Progress and stats live in the current browser profile. If storage is unavailable, the game falls back to memory for that tab.

## Test

Run from the repository root with Node.js 20 or newer.

```sh
node --test tests/game.test.mjs
```

The suite covers area centroids, winding, holes, mirroring, scoring, midnight UTC, daily determinism and consecutive-day exclusion, seed links, and stats. For every silhouette, it checks the perimeter and cutouts for intersections and tests both orientations for ground contact and stage fit.

## Deploy with Cloudflare Pages

Publish this standalone repository to `whossatori/balance` on `main` after review. Open the [Pages creation wizard](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create/pages) and choose **Import an existing Git repository**. Select `whossatori/balance` and authorize repository access if Cloudflare prompts you. Choose **Begin setup**.

| Cloudflare setting | Value |
| --- | --- |
| Project name | `balance-satos` or another available name |
| Production branch | `main` |
| Framework preset | None |
| Root directory (advanced) | Leave blank for the repository root |
| Build command | Leave blank |
| Build output directory | `public` |
| Environment variables and bindings | None |
| Custom domain | `balance.satos.cc` |

Select **Save and Deploy**. Once the deployment succeeds, open the new project's **Custom domains** tab, choose **Set up a custom domain**, enter `balance.satos.cc`, and confirm. Cloudflare can add the CNAME if the DNS zone is managed in the same account. With external DNS, attach the hostname in Pages first, then add a CNAME for `balance` pointing to the new project's actual `*.pages.dev` hostname. Wait for the domain and certificate to become active, then open the custom domain and play a round. [Git-connected Pages setup](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

## Add silhouettes without changing older puzzles

Append geometry to `public/shapes.mjs`. Each shape has one simple perimeter and optional disjoint cutouts strictly inside it. Curved rings are sampled into points before use. The SVG's even-odd fill and the centroid calculation use the same vertices.

Preserve each published pool's order, membership, and geometry. To roll out additions, append a new pool with a new ID and future UTC start date in `public/game.mjs`. Give each of its alternating daily groups at least ten shapes so the first puzzle can exclude up to five from the preceding day's pool. Earlier dates and Unlimited share seeds still use their original versions.
