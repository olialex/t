import type { LibraryIcon } from '../../lib/svg.ts';
import type { AuditEntry, NewTenantInput, TenantPatch, TenantRow } from '../../lib/super.ts';

export interface SuperSession {
  userId: string;
  email: string;
}

/** Datos para entregarle al dueño. La contraseña temporal solo se muestra una vez. */
export interface OwnerCredentials {
  email: string;
  password?: string;
  /** El correo ya tenía cuenta: se enlazó sin crear contraseña. */
  existing?: boolean;
}

export interface CreatedTenant {
  tenant: TenantRow;
  owner: OwnerCredentials;
}

/** Lo que devuelve el servidor tras guardar un cambio (los números no cambian: no se vuelven a pedir). */
export type TenantSaved = Pick<TenantRow, 'id' | 'plan' | 'aiPlan' | 'status' | 'name' | 'updatedAt'> & { suspendedReason?: string };

export interface SuperRepo {
  readonly mode: 'local' | 'supabase';
  getSession(): Promise<SuperSession | null>;
  signIn(email: string, password: string): Promise<SuperSession>;
  signOut(): Promise<void>;
  listTenants(): Promise<TenantRow[]>;
  createTenant(input: NewTenantInput): Promise<CreatedTenant>;
  updateTenant(id: string, patch: TenantPatch): Promise<TenantSaved>;
  resetOwnerPassword(tenantId: string): Promise<OwnerCredentials>;
  /** Borra para siempre. Solo tiendas archivadas y repitiendo su dirección. Falla si tiene pedidos u otros datos. */
  deleteTenant(id: string, slug: string): Promise<void>;
  listAudit(limit?: number): Promise<AuditEntry[]>;
  /** Biblioteca de iconos SVG: solo el super admin sube y borra. */
  listIcons(): Promise<LibraryIcon[]>;
  saveIcon(icon: LibraryIcon): Promise<LibraryIcon>;
  deleteIcon(slug: string): Promise<void>;
  /** Biblioteca de fuentes de la plataforma: solo el super admin carga y borra. */
  listFonts(): Promise<import('../../types.ts').PlatformFont[]>;
  saveFont(
    font: import('../../types.ts').PlatformFont,
    file?: { bytes: Uint8Array; mime: string; fileName: string },
  ): Promise<import('../../types.ts').PlatformFont>;
  deleteFont(id: string): Promise<void>;
}
