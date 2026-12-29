#pragma once

#include <stdbool.h>
#include <stdint.h>

// One worker owns a handle from open to close. All slices are borrowed only
// for the duration of a call. A completed frame stays ready until read.
uint64_t streak_link_open(void);
uint64_t streak_link_url(uint64_t handle, uint8_t *out, uint64_t cap);
uint64_t streak_link_qr(const uint8_t *url, uint64_t length, uint8_t *out, uint64_t cap);
int32_t streak_link_step(uint64_t handle);
uint64_t streak_link_code(uint64_t handle, uint8_t *out, uint64_t cap);
uint64_t streak_link_size(uint64_t handle);
bool streak_link_read(uint64_t handle, uint8_t *out, uint64_t cap);
bool streak_link_send(uint64_t handle, const uint8_t *data, uint64_t length);
void streak_link_close(uint64_t handle);
