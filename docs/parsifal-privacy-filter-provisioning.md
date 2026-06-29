# Privacy-Filter (Layer 2 NER) — Provisioning

The Governance Demo's masking pipeline has three detection layers:

1. **Dictionary (L1, built-in, always on)** — harvests supplier/company/employee/code
   names from the structured Cartus/Lodestar tool output. This is the high-recall path
   for **client/company names** in this app, because the names arrive as typed fields.
2. **Regex floor (built-in, always on)** — email, phone, credit-card, IBAN.
3. **privacy-filter.cpp NER (L2, optional)** — a local PII model
   ([`openai/privacy-filter`](https://huggingface.co/openai/privacy-filter) family) run
   through [`privacy-filter.cpp`](https://github.com/localai-org/privacy-filter.cpp).
   Adds free-text **person / email / phone / address / account / secret** detection.

> **Scope caveat.** privacy-filter is a *PII* detector. Its label set is
> `private_person`, `private_email`, `private_phone`, `private_address`, `private_url`,
> `private_date`, `account_number`, `secret` — there is **no company/organization
> label** (the base model is trained to *preserve* organizations). Company/supplier
> names remain the job of Layer 1 (dictionary from tool output). L2 only widens
> coverage of *personal* data in free text.

Until L2 is provisioned the demo runs fully on L1 + regex; the detector panel shows
**"not provisioned"**. No fake spans are ever produced.

## Status: provisioned (this machine)

L2 is **built and wired** on this box. Artifacts live on a **space-free path**
(`C:\Users\RZHOU\Desktop\pf-detector\`) — see the build note below for why.

- Binary: `C:\Users\RZHOU\Desktop\pf-detector\privacy-filter.cpp\build\release\pf-cli.exe`
- Model:  `C:\Users\RZHOU\Desktop\pf-detector\privacy-filter-q8.gguf` (q8, ~1.6 GB)
- Wired in `.env.local` via `PARSIFAL_PF_BIN` / `PARSIFAL_PF_MODEL` (restart the BFF to pick up).

## 1. Build `pf-cli` (Windows, no Visual Studio / no WSL)

There is no C++ toolchain on this box and no prebuilt release upstream, so the binary
is built from source with a **portable MinGW toolchain** — no installer, no admin.

> **Critical: build from a path with NO spaces.** MinGW's `ld` splits paths at the
> space, so building under `...\Parsifal Demo\...` fails with
> `ld.exe: cannot find C:/Users/RZHOU/Desktop/Parsifal: No such file or directory`.
> Everything below lives under `C:\Users\RZHOU\Desktop\pf-detector\`. The resulting
> `.exe` is statically linked, so it runs fine when spawned from the spaced repo path.

Toolchain (all downloaded as **non-SFX archives** — Windows Defender quarantines
w64devkit's self-extracting GCC `.exe` as a false positive; winlibs `.7z` survives):

- winlibs MinGW-w64 **GCC 16.1.0** (UCRT) — `…/winlibs_mingw` release `.7z`.
- **CMake 4.3.3** portable `.zip` from Kitware.
- `7zr.exe` (7-Zip console extractor) to unpack the `.7z`.

```sh
# from the space-free root
git clone --recursive --depth 1 https://github.com/localai-org/privacy-filter.cpp

# GCC 16 dropped transitive <cstdint>; the upstream src/ner.h needs it added:
#   add `#include <cstdint>` near the top of privacy-filter.cpp/src/ner.h

cmake.exe -S privacy-filter.cpp -B privacy-filter.cpp/build/release \
  -G "MinGW Makefiles" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_COMPILER=<mingw>/bin/gcc.exe \
  -DCMAKE_CXX_COMPILER=<mingw>/bin/g++.exe \
  -DCMAKE_MAKE_PROGRAM=<mingw>/bin/mingw32-make.exe \
  -DPF_BUILD_TESTS=OFF -DPF_BUILD_TOOLS=ON -DBUILD_SHARED_LIBS=OFF \
  -DGGML_OPENMP=OFF \
  -DCMAKE_EXE_LINKER_FLAGS="-static -static-libgcc -static-libstdc++"

cmake.exe --build privacy-filter.cpp/build/release --target pf-cli -j 6
# -> privacy-filter.cpp/build/release/pf-cli.exe
```

- `GGML_OPENMP=OFF` drops the only non-system DLL dependency (`libgomp-1.dll`), so the
  exe loads against Windows system DLLs only — fully self-contained when the BFF spawns
  it without the toolchain on `PATH`. (Perf cost is negligible: tiny model, short text.)
- `-static*` linker flags fold `libstdc++` / `libgcc` / `libwinpthread` into the exe.
- Confirm with `objdump -p pf-cli.exe | grep "DLL Name"` — only `KERNEL32`, `ADVAPI32`,
  and the `api-ms-win-crt-*` UCRT stubs should appear.

For a GPU build add `-DPF_VULKAN=ON` or `-DPF_CUDA=ON` (see the repo README).

## 2. Fetch the GGUF model

Pre-converted GGUFs (HuggingFace, `LocalAI-io/privacy-filter-GGUF`):

- `privacy-filter-q8.gguf` (~1.6 GB) — recommended for CPU/edge; what this box uses.
- `privacy-filter-f16.gguf` (~2.8 GB) — reference precision; prefer if RAM allows
  (a missed PII span is a leak; q8 is a deliberate size/speed tradeoff).

The multilingual fine-tune (`LocalAI-io/privacy-filter-multilingual-GGUF`, 54 categories,
16 languages) is a drop-in if you need non-English coverage — still no company label.

## 3. Point the demo at it

Set two env vars (in `.env.local` or the process environment) and restart the BFF.
These are the live values on this box:

```sh
PARSIFAL_PF_BIN=C:\Users\RZHOU\Desktop\pf-detector\privacy-filter.cpp\build\release\pf-cli.exe
PARSIFAL_PF_MODEL=C:\Users\RZHOU\Desktop\pf-detector\privacy-filter-q8.gguf
```

Both must point at files that exist, or `detectorStatus()` reports "configured paths do
not exist". When both resolve, the demo's detector panel turns green and the L2 spans
appear in the detection table tagged `privacy-filter`.

## 4. Verify

```sh
printf 'Contact Sarah Boateng using IBAN GB82WEST12345698765432' | \
  pf-cli.exe --classify privacy-filter-q8.gguf 0.5 cpu
```

The server invokes exactly this — `pf-cli --classify <model> <threshold> cpu` with the
text on **stdin** — and parses a **JSON array** from stdout:

```json
[
 {"entity_group": "private_person", "start": 66, "end": 79, "score": 1.0, "text": "Sarah Boateng"},
 {"entity_group": "account_number", "start": 91, "end": 113, "score": 0.98, "text": "GB82WEST12345698765432"}
]
```

Cold start (model load + inference) is ~10-15 s for short text on CPU, so the spawn
timeout defaults to **30 s** (`PARSIFAL_PF_TIMEOUT_MS`), with graceful fallback to `[]`
on timeout or any error. The parser lives in
`packages/server/src/lib/masking/pii-detector.ts` (`privacyFilterDetect`).

## Related flags

| Env var | Effect | Default |
|---|---|---|
| `PARSIFAL_PF_BIN` / `PARSIFAL_PF_MODEL` | Enable the L2 NER detector | unset (L2 off) |
| `PARSIFAL_PF_THRESHOLD` | L2 detection score threshold | `0.5` |
| `PARSIFAL_PF_TIMEOUT_MS` | L2 spawn timeout (cold load ~10-15 s) | `30000` |
| `PARSIFAL_MASK_MODEL_INPUT` | Apply masking on the real model-bound pipeline (live chat masks model-bound data by default) | ON |
| `PARSIFAL_AUDIT_READONLY` | Read-only audit mode (blocks export endpoints) | OFF |
| `PARSIFAL_AUDIT_LOG` | Immutable audit logging | ON |

> The Governance Demo records audit entries and shows masking regardless of the global
> masking flag — it constructs its own per-request masker so the pipeline is always
> visible. The flags above govern the **live chat** pipeline, not the demo page.
