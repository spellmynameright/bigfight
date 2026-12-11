import { TRAINING_BAG } from '../data/enemies';
import { Fighter } from '../entities/Fighter';
import { TrainingBagRig } from '../rigs/enemyBuilders';

export class PracticeBag extends Fighter {
  constructor(readonly bagRig = new TrainingBagRig(TRAINING_BAG)) {
    super(TRAINING_BAG, 'enemy', bagRig);
  }
}
