// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=93a9e1f1deeb'
import { refinger } from './fingering.js?v=93a9e1f1deeb'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({ id, result: refinger(cues, { ...wish, plan: planFingerings }) })
