# GLOSSARY

Domain vocabulary for the seams in this codebase. Architecture reviews should
reuse these terms instead of inventing new ones. (Architecture vocabulary —
module, interface, depth, seam, adapter, leverage, locality — follows the
codebase-design skill.)

## Design graph

The prepared view of a canvas design: cleaned adjacency (component nodes only,
parallel edges deduped, optionally sync-only), in-degrees, entry nodes, and
reachability. One preparation (`src/engine/designGraph.ts`) serves the
simulator, the scorer, the latency rule, reference-solution layout, and the
tests. Callers state their policy as options; the walks are shared.

## Catalog semantics

What a catalog entry _is_, derived from its concept roles and categories:
load balancer, queue, durable store, cache, edge service, outage-exempt entry,
free service (`src/data/semantics.ts`). `check-catalog` pins each predicate's
extension so a catalog edit that changes what "queue" means fails the build.

## Node view

A node's effective identity and configuration, resolved once
(`src/data/nodeView.ts`): the catalog id after the concept bridge, schema
defaults merged under the node's stored config, and the derived capacity.
Every consumer that needs "what is this node and how is it configured" reads
through here.

## Analysis run

The pure core of the simulate pipeline (`src/engine/analyze.ts`): filter
component nodes, run the ticked engine, map metrics to the runtime fields the
canvas renders, join labels. The UI only wires its results into stores;
scoring takes the metrics map explicitly.

## Billing table

Per-service pricing declared beside the config schema
(`src/data/billing.ts`), walked by the estimate assembly in `src/lib/cost.ts`.
`manualPricing.ts` holds the one rate not in the generated pricing file, under
a `check-catalog` pin.

## Presence verdict

Where an architectural role stands relative to the request path — `connected`
(on a wired path), `placed` (anywhere), or `absent`
(`src/scoring/concepts.ts`). The rubric's core invariant: presence earns
nothing without reachability.
