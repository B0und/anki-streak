package com.ankistreak.anime

// A slow Glance composition must not overwrite a newer appearance or widget size.
internal class Publication {
  private var generation = 0L
  @Synchronized fun invalidate(change: () -> Unit = {}) { generation++; change() }
  @Synchronized fun begin() = generation
  @Synchronized fun submit(ticket: Long, update: () -> Unit) {
    if (ticket == generation) update()
  }
}
