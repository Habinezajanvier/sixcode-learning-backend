import { Inject, Injectable } from '@nestjs/common';

import {
  FILE_STORAGE_SETTINGS,
  type FileStorageSettings,
} from '../files.config';
import { LocalStorageProvider } from './local-storage.provider';
import {
  StorageProvider,
  StorageProviderNotConfiguredError,
} from './storage-provider';

type StorageProviderFactory = (
  name: string,
  settings: FileStorageSettings,
) => StorageProvider;

const STORAGE_PROVIDER_FACTORIES: Record<string, StorageProviderFactory> = {
  local: (name, settings) => new LocalStorageProvider(name, settings.localRoot),
};

@Injectable()
export class StorageProviderRegistry {
  private readonly providers = new Map<string, StorageProvider>();
  private readonly defaultName: string;

  constructor(@Inject(FILE_STORAGE_SETTINGS) settings: FileStorageSettings) {
    for (const name of settings.enabledProviders) {
      const factory = STORAGE_PROVIDER_FACTORIES[name];
      if (!factory) throw new StorageProviderNotConfiguredError(name);
      this.register(factory(name, settings));
    }

    if (!this.providers.has(settings.defaultProvider)) {
      throw new StorageProviderNotConfiguredError(settings.defaultProvider);
    }

    this.defaultName = settings.defaultProvider;
  }

  register(provider: StorageProvider): void {
    this.providers.set(provider.name, provider);
  }

  has(name: string): boolean {
    return this.providers.has(name);
  }

  get(name: string): StorageProvider {
    const provider = this.providers.get(name);
    if (!provider) throw new StorageProviderNotConfiguredError(name);
    return provider;
  }

  getDefault(): StorageProvider {
    return this.get(this.defaultName);
  }
}
