import { Guest } from '../../../components/guest'

export default async function GuestPage({params}) {
  const {id} = await params
  return <Guest id={id} />
}
