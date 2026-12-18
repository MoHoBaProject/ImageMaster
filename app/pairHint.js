// Pair mode prompt builder: the far-camera text goes FIRST (models weight early words most)
// and is repeated short at the end. Tweak only this file to change the distance.
// Distance is 30% farther than before (camera pushed back, people ~30% smaller).
const FAR_START =
  "Extreme long shot, ultra-wide 12mm lens, camera standing very far away, 30% farther than a normal wide shot, at the opposite end of a large room, " +
  "the entire space visible from floor to ceiling with very large empty margins on all four sides, " +
  "every person is a tiny distant figure, about 30% smaller in the frame, filling only a very small part of the image. ";

const FAR_END =
  " Very distant wide view, tiny figures, plenty of surrounding space, fine detail across the whole frame.";

export function buildPairPrompt(prompt) {
  return FAR_START + prompt + FAR_END;
}
