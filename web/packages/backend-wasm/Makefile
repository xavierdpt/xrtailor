CC      := clang-19
CFLAGS  := --target=wasm32 -std=c17 -O2 -Wall -Wextra -Werror -ffreestanding -nostdlib \
           -msimd128 -mbulk-memory -mnontrapping-fptoint
LDFLAGS := -fuse-ld=/usr/bin/wasm-ld-19 -Wl,--no-entry \
           -Wl,--stack-first -Wl,--export-table -Wl,--max-memory=1073741824
OUT     := dist/solver.wasm

$(OUT): $(wildcard native/*.c) $(wildcard native/*.h) Makefile
	mkdir -p dist
	$(CC) $(CFLAGS) $(LDFLAGS) -o $@ $(filter %.c,$^)
