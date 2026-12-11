import { vi } from 'vitest';

export function mockCatalogueAudio() {
    class MockCatalogueAudio extends EventTarget {
      src = '';
      preload = '';
      currentTime = 0;
      duration = 240;
      volume = 1;
      muted = false;
      ended = false;
  
      async play() {
        this.dispatchEvent(new Event('playing'));
      }
  
      pause() {
        this.dispatchEvent(new Event('pause'));
      }
  
      load() {}
  
      removeAttribute(attribute: string) {
        if (attribute === 'src') this.src = '';
      }
    }
  
    vi.stubGlobal('Audio', MockCatalogueAudio);
  }