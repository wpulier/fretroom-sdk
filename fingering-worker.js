// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=c4fb34da77d3'
import { refinger } from './fingering.js?v=c4fb34da77d3'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({ id, result: refinger(cues, { ...wish, plan: planFingerings }) })
