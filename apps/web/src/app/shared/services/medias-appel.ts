// shared/services/medias-appel.ts — les reglages du micro et de la camera
// des appels video (lot M7), partages avec le test de l'appareil de la
// teleconsultation (lot T1) : le patient teste exactement ce que l'appel
// utilisera.

/** La voix, nettoyee par le navigateur. */
export const AUDIO_APPEL: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/** Une image modeste : les forfaits sont chers et les reseaux lents. */
export const VIDEO_APPEL: MediaTrackConstraints = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
