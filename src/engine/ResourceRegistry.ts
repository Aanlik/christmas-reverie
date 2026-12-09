export interface Disposable {
  dispose(): void;
}

export class ResourceRegistry {
  private items = new Set<Disposable>();

  track<T extends Disposable>(resource: T): T {
    this.items.add(resource);
    return resource;
  }

  release(resource: Disposable | null | undefined): void {
    if (!resource) return;
    if (this.items.has(resource)) {
      this.items.delete(resource);
    }
    try {
      resource.dispose();
    } catch {
      // Ignore already disposed resources
    }
  }

  disposeAll(): void {
    for (const item of this.items) {
      try {
        item.dispose();
      } catch {
        // Best-effort cleanup
      }
    }
    this.items.clear();
  }

  get size(): number {
    return this.items.size;
  }
}
