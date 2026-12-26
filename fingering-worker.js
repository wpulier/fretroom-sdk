// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=0d0fc9ac7e84'
import { refinger } from './fingering.js?v=0d0fc9ac7e84'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({ id, result: refinger(cues, { ...wish, plan: planFingerings }) })
