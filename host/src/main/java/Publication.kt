package com.ankistreak.anime

// A slow bitmap render must not overwrite a newer appearance or widget size.
internal class Publication {
  private var generation = 0L
  @Synchronized fun invalidate() { generation++ }
  @Synchronized fun begin() = generation
  @Synchronized fun submit(ticket: Long, update: () -> Unit) {
    if (ticket == generation) update()
  }
}
