import { Screen } from '../../../components/screen'

export default async function ScreenPage({params}) {
  const {id} = await params
  return <Screen id={id} />
}
