// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=f4b34b1c8583'
import { refinger } from './fingering.js?v=f4b34b1c8583'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({
    id,
    result: refinger(cues, { ...wish, plan: planFingerings }),
  })
