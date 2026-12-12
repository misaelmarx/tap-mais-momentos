export function nextPhoto(photos, {current, normal, shown, preferNew, skip = new Set()}) {
  const available = photos.filter(photo => !skip.has(photo.id) && photo.id !== current)
  if (!available.length) return null
  if (preferNew) {
    const fresh = available.filter(photo => shown.get(photo.id) !== photo.published)
      .sort((a, b) => a.published - b.published)
    if (fresh.length) return {id: fresh[0].id, fresh: true}
  }
  // The API returns newest first. Start the regular rotation with the oldest photo.
  const rotation = [...photos].reverse()
  const from = rotation.findIndex(photo => photo.id === normal)
  for (let step = 1; step <= rotation.length; step++) {
    const photo = rotation[(from + step) % rotation.length]
    if (!skip.has(photo.id) && photo.id !== current) return {id: photo.id, fresh: false}
  }
  return null
}

