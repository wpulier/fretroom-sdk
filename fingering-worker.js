// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=3db4cd0e7fe7'
import { refinger } from './fingering.js?v=3db4cd0e7fe7'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({
    id,
    result: refinger(cues, { ...wish, plan: planFingerings }),
  })
