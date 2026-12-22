import type { GetServerSideProps } from "next"

/** Old URL — the health claim checker now lives at /patient/check. */
export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: "/patient/check", permanent: false },
})

export default function PatientMisinfoRedirect() {
  return null
}
