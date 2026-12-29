// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=21058347e97e'
import { refinger } from './fingering.js?v=21058347e97e'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({
    id,
    result: refinger(cues, { ...wish, plan: planFingerings }),
  })
