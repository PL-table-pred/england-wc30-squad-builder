import { AdminBotMaker } from '../../components/AdminBotMaker'

export function AdminBotsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold text-england-navy">QA bots</h2>
        <p className="mt-1 text-sm text-slate-500">
          Preview realistic example squads before publishing. Select a saved example to edit its
          full squad on the pitch.
        </p>
      </div>
      <AdminBotMaker />
    </div>
  )
}
