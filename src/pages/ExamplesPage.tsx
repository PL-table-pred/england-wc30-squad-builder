import { Navigate, useLocation } from 'react-router-dom'

export function ExamplesPage() {
  const location = useLocation()
  return <Navigate replace to={'/leaderboard' + location.search + location.hash} />
}
