// The specs that ask something of the whole repository, whose step runs again after a change to any file of it but a document
import { hostSuite } from '../../scripts/lib/host-suite.ts';

export default hostSuite(import.meta.filename);
