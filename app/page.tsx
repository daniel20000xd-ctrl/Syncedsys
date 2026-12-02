import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isAdminEmail } from '@/lib/admin'
import LogoutButton from '@/components/LogoutButton'
import NoteMatrix from '@/components/NoteMatrix'

export default async function Home() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  if (!isAdminEmail(user.email)) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-4 text-center px-4">
        <h1 className="text-xl font-semibold text-gray-800">Syncedsys</h1>
        <p className="text-gray-500">You&apos;re logged in. Nothing here yet.</p>
        <LogoutButton />
      </main>
    )
  }

  return (
    <main className="flex min-h-dvh flex-col items-center bg-gray-50 px-3 py-4 sm:px-8">
      <div className="flex w-full max-w-[max(32rem,calc(100dvh-6rem))] flex-col">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-semibold text-gray-800">Notes</h1>
          <div className="flex items-center gap-4">
            <Link href="/daemon" className="text-sm text-gray-600 hover:text-gray-900 underline underline-offset-4">Daemon console</Link>
            <LogoutButton />
          </div>
        </div>
        <div className="h-[calc(100dvh-6rem)] min-h-96 sm:h-auto sm:aspect-square">
          <NoteMatrix />
        </div>
      </div>
    </main>
  )
}
