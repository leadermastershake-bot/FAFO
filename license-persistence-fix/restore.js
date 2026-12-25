const DATA_STORES = ['entries', 'clients', 'expenses', 'resources', 'notes', 'attachments', 'settings', 'issuedCodes', 'auditLog']

export async function replaceAllStores(store, parsed) {
  for (const key of DATA_STORES) {
    if (Array.isArray(parsed[key])) {
      await store.replaceAll(key, parsed[key])
    }
  }
}
