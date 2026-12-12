import { Operator } from '../../../components/operator'

export default async function EventPage({params}) {
  const {id} = await params
  return <Operator id={id} />
}
