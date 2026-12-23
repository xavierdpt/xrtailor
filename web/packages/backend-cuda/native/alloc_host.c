/* The allocator that the C files shared with the WebAssembly solver expect. */
#include <stdlib.h>
#include "alloc.h"

void *wasm_alloc(size_t size) { return malloc(size ? size : 1); }
void wasm_free(void *ptr) { free(ptr); }
