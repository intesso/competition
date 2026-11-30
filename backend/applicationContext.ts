import { ICalculationContext } from './src/calculation/interfaces'
import { CalculationService } from './src/calculation/service'
import { IJudgingRuleContext } from './src/judging/interfaces'
import { JudgingRuleService } from './src/judging/service'
import { ILiveContext } from './src/live/interfaces'
import { LiveService } from './src/live/service'
import { IPeopleContext } from './src/people/interfaces'
import { PeopleService } from './src/people/service'
import { IRecordContext } from './src/records/interfaces'
import { RecordService } from './src/records/service'
import { ISoundContext } from './src/sound/interfaces'
import { SoundService } from './src/sound/service'
import { IRegistrationContext } from './src/registration/interfaces'
import { RegistrationService } from './src/registration/service'
import { ISnapshotContext } from './src/snapshot/interfaces'
import { SnapshotService } from './src/snapshot/service'
import { ITournamentContext } from './src/tournament/interfaces'
import { TournamentService } from './src/tournament/service'

export interface IGetApplicationContext {
  getApplicationContext : () => IApplicationContext
}

export interface IApplicationContext {
  judging: IJudgingRuleContext
  tournament: ITournamentContext
  people: IPeopleContext
  calculation: ICalculationContext
  records: IRecordContext
  live: ILiveContext
  sound: ISoundContext
  snapshots: ISnapshotContext
  registration: IRegistrationContext
}

export const applicationContext: IApplicationContext = {
  judging: new JudgingRuleService(getApplicationContext),
  tournament: new TournamentService(getApplicationContext),
  people: new PeopleService(getApplicationContext),
  calculation: new CalculationService(getApplicationContext),
  records: new RecordService(getApplicationContext),
  live: new LiveService(getApplicationContext),
  sound: new SoundService(getApplicationContext),
  snapshots: new SnapshotService(getApplicationContext),
  registration: new RegistrationService(getApplicationContext)
}

export function getApplicationContext () {
  return applicationContext
}
