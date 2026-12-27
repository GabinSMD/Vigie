import { weatherFrom } from './weather';

describe('météo de la maison', () => {
  it('lit le cookie posé par home, de jour comme de nuit', () => {
    expect(weatherFrom('a=1; maison_meteo=sunny|-3|0; b=2')).toMatchObject({ degrees: -3, words: 'Ensoleillé' });
    expect(weatherFrom('maison_meteo=partlycloudy|8|1')?.path).not.toBe(weatherFrom('maison_meteo=partlycloudy|8|0')?.path);
  });

  it('ne montre rien sans cookie, ou avec une valeur inconnue', () => {
    expect(weatherFrom('')).toBeNull();
    expect(weatherFrom('maison_meteo=soupe|8|0')).toBeNull();
    expect(weatherFrom('maison_meteo=sunny||0')).toBeNull();
  });
});
