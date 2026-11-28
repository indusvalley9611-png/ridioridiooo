// Browser speech recognition requires HTTPS, user interaction and microphone permission.
export function voiceSearchError(code: string, france: boolean): string {
  if (code === 'not-allowed' || code === 'service-not-allowed') return france
    ? 'Autorisez le microphone dans les paramètres du navigateur, puis réessayez.'
    : 'Allow microphone access in your browser site settings, then try again.';
  if (code === 'audio-capture') return france ? 'Aucun microphone disponible.' : 'No microphone is available. Check your device input.';
  if (code === 'no-speech') return france ? 'Aucune parole détectée. Réessayez.' : 'No speech detected. Tap the microphone and speak again.';
  if (code === 'network') return france ? 'Service vocal indisponible. Saisissez le lieu.' : 'Speech service unavailable. Type the location or try again.';
  return france ? 'Recherche vocale indisponible. Saisissez le lieu.' : 'Voice search is unavailable. Type the location or try again.';
}
