// The packs as this window holds them: what they declare and which of them run.
import { createWindowPackCatalog, HOST, hostDeclaration } from '@apackdev/host/fe';
import { followHost } from '@/runtime/followed';

export const windowCatalog = createWindowPackCatalog(followHost(HOST.packs, 'catalog'), [hostDeclaration]);
