/**
 * SP-PRODUCT-004B: the founder's answers to the six questions on the reaction concepts (December 15 concepts,
 * decided December 16). Each answer is one constant here, read by the reaction screens, so a change of mind is a
 * one-line change. docs/sp-product-004/REACTIONS-004B.md lists them with what each alternative does.
 *
 * The screens take these as defaults; tests pass the alternatives explicitly to prove both branches.
 */

/**
 * Question 1. While recording is paused, the original keeps playing if it was playing, and the published reaction
 * replays what really happened: the original jumps forward at the join. Alternative 'pauses_too': pausing the
 * recording also pauses the original, and resuming the recording plays it again from where it stopped.
 */
export type OriginalOnRecordingPause = 'keeps_playing' | 'pauses_too'
export const ORIGINAL_ON_RECORDING_PAUSE: OriginalOnRecordingPause = 'keeps_playing'

/**
 * Question 2 (decided Dec 16: include it). The paused screen offers "Undo last segment": after a confirmation it
 * removes only the most recently recorded segment (everything from the last Record or Resume to the pause). Retake in
 * the preview still starts over. false: no Undo on the paused screen.
 */
export const UNDO_LAST_SEGMENT: boolean = true

/**
 * Question 3. The original's sound while recording is left to the member (its own volume, and a one-time tip that
 * headphones keep it out of the recording). Alternative 'lowered': the original plays at LOWERED_VOLUME while the
 * camera records, and the tip is not shown.
 */
export type OriginalSoundWhileRecording = 'member' | 'lowered'
export const ORIGINAL_SOUND_WHILE_RECORDING: OriginalSoundWhileRecording = 'member'
export const LOWERED_VOLUME = 0.2

/**
 * Question 4. An uploaded reaction to a video gets one alignment control, "Where should <name>'s video start?",
 * defaulting to both starting together. false: uploads always start together, with no control.
 */
export const UPLOAD_ALIGNMENT: boolean = true

/*
 * Question 5 (a written reaction shown at a moment of the original) is retired: founder decision (Dec 27), new reactions
 * are videos only, so there is no written reaction to place.
 */

/**
 * Question 6. Reactions made with the earlier sequence editor are not converted: they keep playing in the earlier
 * player as one continuous video. (Converting them would be a data change, not a switch here: none is built.)
 */
export const EARLIER_REACTIONS_UNCHANGED: boolean = true
