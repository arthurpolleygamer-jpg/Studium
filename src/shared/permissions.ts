/**
 * Matriz de permissões por papel. Funções PURAS e fonte única: nenhuma rota decide acesso
 * por conta própria; todas perguntam aqui. Para mudar quem pode o quê, edite SÓ esta matriz
 * (e o teste que a espelha à mão).
 */
import type { Role } from './api';

export const ROLES: readonly Role[] = ['student', 'teacher', 'reviewer', 'editor', 'admin', 'superadmin'];
export const STAFF_ROLES: readonly Role[] = ['teacher', 'reviewer', 'editor', 'admin', 'superadmin'];

export const PERMISSIONS = [
  'panel:access',
  'content:read',
  'content:draft',
  'content:submit',
  'content:review',
  'content:publish',
  'structure:manage',
  'import:run',
  'export:run',
  'reports:read',
  'users:read',
  'users:create',
  'users:update_role',
  'users:disable',
  'users:reset_password',
  'audit:read',
  'backup:create',
  'analytics:read',
  'billing:manage',
  'ai:generate',
  'sources:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

const MATRIX: Record<Role, readonly Permission[]> = {
  student: [],
  teacher: ['panel:access', 'content:read', 'content:draft', 'content:submit', 'export:run', 'reports:read', 'ai:generate'],
  reviewer: ['panel:access', 'content:read', 'content:review', 'export:run', 'reports:read'],
  editor: [
    'panel:access', 'content:read', 'content:draft', 'content:submit', 'import:run', 'export:run', 'reports:read', 'ai:generate', 'sources:manage',
  ],
  admin: [
    'panel:access', 'content:read', 'content:draft', 'content:submit', 'content:review', 'content:publish',
    'structure:manage', 'import:run', 'export:run', 'reports:read',
    'users:read', 'users:create', 'users:update_role', 'users:disable', 'users:reset_password',
    'audit:read', 'backup:create', 'analytics:read', 'billing:manage', 'ai:generate', 'sources:manage',
  ],
  superadmin: ALL,
};

/** Papéis cujo acesso a conteúdo é limitado às disciplinas atribuídas (aplicado a partir da 12.3). */
export const SCOPED_ROLES: readonly Role[] = ['teacher'];

export const can = (role: Role, permission: Permission): boolean => MATRIX[role].includes(permission);
export const permissionsFor = (role: Role): readonly Permission[] => MATRIX[role];

// ---- Quem pode atribuir e gerenciar quais papéis -----------------------------------------

/** Papéis que `actor` pode conceder. Ninguém concede papel igual ou acima do seu, exceto superadmin. */
export function assignableRoles(actor: Role): readonly Role[] {
  if (actor === 'superadmin') return ROLES;
  if (actor === 'admin') return ['student', 'teacher', 'reviewer', 'editor'];
  return [];
}

/** `actor` pode gerenciar (alterar, desativar, redefinir senha de) uma conta cujo papel atual é `target`? */
export function canManageUser(actor: Role, target: Role): boolean {
  if (actor === 'superadmin') return true;
  if (actor === 'admin') return target !== 'admin' && target !== 'superadmin';
  return false;
}

export function canChangeRole(actor: Role, targetCurrent: Role, newRole: Role): boolean {
  return canManageUser(actor, targetCurrent) && assignableRoles(actor).includes(newRole);
}
