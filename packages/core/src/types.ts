export type AuthMetadata = Record<string, unknown>

export type AuthUser<TMetadata extends AuthMetadata = AuthMetadata> = {
  id: string
  email: string | null
  name: string | null
  avatarUrl: string | null
  metadata: TMetadata
}

export type AuthSession<TUser extends AuthUser = AuthUser> = {
  user: TUser
  accessToken: string | null
  expiresAt: Date | null
}

export type Credentials = { email: string; password: string }
export type OAuthOptions = { redirectTo: string; provider?: string; queryParams?: Record<string, string> }
export type Unsubscribe = () => void
export type AuthStateCallback<TUser extends AuthUser = AuthUser> = (session: AuthSession<TUser> | null) => void

export interface AuthProvider<TUser extends AuthUser = AuthUser> {
  getSession(): Promise<AuthSession<TUser> | null>
  getUser(): Promise<TUser | null>
  getAccessToken(): Promise<string | null>
  refreshSession(): Promise<AuthSession<TUser> | null>
  signIn(credentials: Credentials): Promise<AuthSession<TUser>>
  signInWithOAuth(options: OAuthOptions): Promise<void>
  signOut(): Promise<void>
  requestPasswordReset(email: string, redirectTo: string): Promise<void>
  updatePassword(password: string): Promise<void>
  onAuthStateChange(callback: AuthStateCallback<TUser>): Unsubscribe
}

export type AccessContext<TRole extends string = string, TPermission extends string = string> = {
  role: TRole
  permissions: readonly TPermission[]
  organizationId?: string
}

export type Organization = { id: string; name: string; slug?: string | null }

export type OrganizationMembership<TRole extends string = string, TPermission extends string = string> = {
  id: string
  organizationId: string
  userId: string
  role: TRole
  permissions: readonly TPermission[]
  status: 'active' | 'invited' | 'suspended' | 'removed'
  organization?: Organization | null
}

export type OrganizationMode = 'single' | 'multi'

export interface OrganizationAccessProvider<TRole extends string = string, TPermission extends string = string> {
  mode: OrganizationMode
  listMemberships(): Promise<readonly OrganizationMembership<TRole, TPermission>[]>
  getMembership(organizationId?: string): Promise<OrganizationMembership<TRole, TPermission> | null>
  getContext(organizationId?: string): Promise<AccessContext<TRole, TPermission> | null>
}

export type AccessDefinition = Record<string, readonly string[]>
export type RoleOf<T extends AccessDefinition> = keyof T & string
export type PermissionOf<T extends AccessDefinition> = T[RoleOf<T>][number]

export type PermissionMap<TRole extends string, TPermission extends string> = {
  [role in TRole]: readonly TPermission[]
}
