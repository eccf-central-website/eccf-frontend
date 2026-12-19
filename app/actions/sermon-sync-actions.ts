'use server'

import { revalidatePath } from 'next/cache'
import { canAccessSermons, requirePermission } from '@/lib/dashboard/rbac'
import { getSession } from '@/lib/dashboard/auth'
import { runSermonSync } from '@/lib/sermonSync'

export async function syncSermonsAction() {
  const session = await getSession()
  if (!session) {
    return { success: false, error: 'Unauthorized: Authentication required.' }
  }

  if (!canAccessSermons(session)) {
    return {
      success: false,
      error: 'Permission denied: Available to Media Team, CSGB, and Chaplain accounts.',
    }
  }

  try {
    requirePermission(session.role, 'sermons:sync', session)
  } catch (e) {
    return { success: false, error: (e as Error).message }
  }

  try {
    const data = await runSermonSync()
    revalidatePath('/')
    revalidatePath('/sermons')
    revalidatePath('/dashboard')
    revalidatePath('/dashboard/sermons')

    return { success: true, ...data }
  } catch (err) {
    console.error('[syncSermonsAction] Failed to execute sermon sync:', err)
    return { success: false, error: 'Failed to complete sermon sync.' }
  }
}
