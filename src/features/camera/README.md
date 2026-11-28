# Camera Input Feature

Owns optional visual input and frame capture.

## Contract

Implement `CameraInputConnection` from `contracts.ts`.

## Responsibilities

- Start and stop the camera.
- Capture a frame.
- Emit frame updates for downstream analysis.
- Handle permissions and hardware errors outside the UI.

Do not add rendering or browser UI code to this folder.
