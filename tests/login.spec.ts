import {test, expect} from '@playwright/test';
import {LoginPage} from '../src/pages/LoginPage';
import {config} from '../src/config/config';

const authFile = 'auth.json';

test('Log in to Cozeva', async ({page}) =>{
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login(config.username, config.password);
    await loginPage.reasonforLogin(config.refRM, config.customer);

    //await expect(page).toHaveURL(/\/registries(?:\?|$)/);

    //await loginPage.searchUser();
    //await loginPage.masqueradeUser(config.refRM, config.signature);
})