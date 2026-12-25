// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=659fb2d7aecd'
import { refinger } from './fingering.js?v=659fb2d7aecd'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({ id, result: refinger(cues, { ...wish, plan: planFingerings }) })
