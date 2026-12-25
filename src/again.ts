/** Load something from the network. A phone on a weak signal drops a file now
    and then, so ask once more before giving up. */
export async function again<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch {
    await new Promise((done) => setTimeout(done, 250))
    return load()
  }
}
