// Tries a finger on a shape away from the page. An unusual chord can take seconds.
import { planFingerings } from './sdk/guitar.js?v=6156e7da60b8'
import { refinger } from './fingering.js?v=6156e7da60b8'

onmessage = ({ data: { id, cues, wish } }) =>
  postMessage({
    id,
    result: refinger(cues, { ...wish, plan: planFingerings }),
  })
