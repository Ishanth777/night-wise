# Scoring comparison

Synthetic, identical one-segment inputs. Previous values reproduce the former blend, empty-report bonus and low-data cap. No real locations are assessed.

| Case | Previous score | Updated score | Previous confidence | Updated confidence | Updated evidence | Missing | Difference |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| Mapped signals, no reports | 70 | 76 | 67% | 54% | lights, shops, activity, emergency, cameras | community | Observed values replace prior blending; empty reports are excluded. |
| Lighting missing | 68 | 74 | 63% | 39% | shops, activity, emergency, cameras | lights, community | Lighting is excluded and remaining score weights are normalized. |
| Camera missing | 70 | 73 | 71% | 46% | lights, shops, activity, emergency | community, cameras | Unmapped cameras are excluded from the score. |
| Lighting and camera missing | 68 | 68 | 68% | 32% | shops, activity, emergency | lights, community, cameras | Both missing indicators reduce confidence. |
| Activity estimate only | 60 | 60 | 50% | 7% | activity | lights, shops, community, emergency, cameras | Only the inferred activity value contributes; low-data cap applies. |
| All missing | 60 | Unavailable | 13% | 0% | None | lights, shops, activity, community, emergency, cameras | No environmental assessment can be made. |
| Stale lighting | 68 | 76 | 60% | 47% | lights, shops, activity, emergency, cameras | community | Lighting remains identified as stale and its confidence is reduced. |
| Measured unlit | 52 | 53 | 67% | 54% | lights, shops, activity, emergency, cameras | community | Measured low lighting remains negative evidence. |

The previous scorer blended observed values with class priors and awarded 85 points for an empty report list. The updated scorer uses available values directly, excludes unknowns from the score, and includes missing configured weights in confidence. A low coverage cap and the route risk penalties remain. Run `npx tsx scripts/compare-scoring.ts` from `backend` to regenerate.
