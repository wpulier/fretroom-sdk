// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=20d24730701d'
import { refinger } from './fingering.js?v=20d24730701d'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({
    id,
    result: refinger(cues, { ...wish, plan: planFingerings }),
  })
