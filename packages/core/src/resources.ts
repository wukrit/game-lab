import type { Material, Object3D, Texture } from 'three/webgpu'

export interface Disposable {
  dispose(): void
}

function isTexture(value: unknown): value is Texture {
  return (
    typeof value === 'object' &&
    value !== null &&
    'isTexture' in value &&
    (value as { isTexture?: boolean }).isTexture === true
  )
}

function isDisposable(value: unknown): value is Disposable {
  return (
    typeof value === 'object' &&
    value !== null &&
    'dispose' in value &&
    typeof (value as { dispose?: unknown }).dispose === 'function'
  )
}

/**
 * Tracks GPU resources (geometries, materials, textures, render targets, pipelines)
 * and cleanup callbacks so resets and teardowns never leak WebGPU/WebGL memory.
 */
export class ResourceScope {
  private readonly items = new Set<Disposable>()
  private readonly callbacks = new Set<() => void>()

  track<T extends Disposable>(resource: T): T {
    this.items.add(resource)
    return resource
  }

  trackMaterial(material: Material): Material {
    this.items.add(material)
    for (const value of Object.values(material)) {
      if (isTexture(value)) {
        this.items.add(value)
      }
    }
    return material
  }

  trackObject(root: Object3D): void {
    root.traverse((obj) => {
      const node = obj as {
        isLight?: boolean
        shadow?: { map?: Disposable | null; dispose?: () => void }
        dispose?: () => void
        geometry?: unknown
        material?: Material | Material[]
      }
      if (node.isLight) {
        if (node.shadow?.dispose) {
          const shadow = node.shadow
          this.callbacks.add(() => {
            shadow.map?.dispose()
            shadow.dispose?.()
          })
        }
        if (node.dispose) {
          const light = node
          this.callbacks.add(() => light.dispose?.())
        }
      }
      if (isDisposable(node.geometry)) {
        this.items.add(node.geometry)
      }
      if (node.material) {
        const mats = Array.isArray(node.material) ? node.material : [node.material]
        for (const mat of mats) {
          this.trackMaterial(mat)
        }
      }
    })
  }

  onDispose(fn: () => void): void {
    this.callbacks.add(fn)
  }

  dispose(): void {
    for (const cb of this.callbacks) {
      cb()
    }
    this.callbacks.clear()

    for (const item of this.items) {
      item.dispose()
    }
    this.items.clear()
  }
}
