import { IGetApplicationContext } from '../../applicationContext'
import { Id } from '../lib/common'
import { Club, ClubWithAddress, IPeopleContext, Organisation, Person } from './interfaces'
import { findClubs, findOrganisations, getClubById, getClubByName, getOrganisationById, getOrganisationByName, insertAddress, insertAthlete, insertClub, insertJudge, insertOrganisation, insertPerson, ORGANISATION_KINDS } from './repository'

export class PeopleService implements IPeopleContext {
  getApplicationContext
  constructor (getApplicationContext : IGetApplicationContext['getApplicationContext']) {
    this.getApplicationContext = getApplicationContext
  }

  async addClubWithAddress (club: ClubWithAddress): Promise<ClubWithAddress> {
    const address = await insertAddress({ street: club.street, houseNumber: club.houseNumber, zipCode: club.zipCode, city: club.city, country: club.country })
    const insertedClub = await insertClub({ addressId: address.id, clubName: club.clubName, associationId: club.associationId })
    return { ...club, ...insertedClub }
  }

  async addClub (club: Omit<Club, 'id'>): Promise<Club & Id> {
    const insertedClub = await insertClub({ clubName: club.clubName, associationId: club.associationId })
    return { ...club, ...insertedClub }
  }

  async listClubs (): Promise<(Club & Id)[]> {
    return await findClubs()
  }

  async getClubByName (clubName: string) : Promise<(Club & Id) | null> {
    return await getClubByName(clubName)
  }

  async getClubById (id: string) : Promise<(Club & Id) | null> {
    return await getClubById(id)
  }

  async addOrganisation (organisation: Organisation): Promise<Organisation & Id> {
    const organisationName = (organisation.organisationName || '').trim()
    if (!organisationName) throw new Error('organisationName is missing')
    const organisationKind = organisation.organisationKind || 'club'
    if (!ORGANISATION_KINDS.includes(organisationKind)) throw new Error(`organisationKind "${organisationKind}" is not one of ${ORGANISATION_KINDS.join(', ')}`)
    if (await getOrganisationByName(organisationName)) throw new Error(`an organisation with the name "${organisationName}" exists already`)
    return await insertOrganisation({ organisationName, organisationKind, associationId: organisation.associationId })
  }

  async listOrganisations (): Promise<(Organisation & Id)[]> {
    return await findOrganisations()
  }

  async getOrganisationById (id: string): Promise<(Organisation & Id) | null> {
    return await getOrganisationById(id)
  }

  async addAthlete<P extends Person> (athlete: P): Promise<P & Id> {
    const person = await insertPerson(athlete)
    const insertedAthlete = await insertAthlete({ personId: person.id })
    return { ...athlete, id: insertedAthlete.id }
  }

  async addJudge<P extends Person> (judge: P): Promise<P & Id> {
    const person = await insertPerson(judge)
    const insertedJudge = await insertJudge({ personId: person.id })
    return { ...judge, id: insertedJudge.id }
  }
}
