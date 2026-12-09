import './ui/styles.css';
import { AppController } from './app/AppController.ts';

const root = document.getElementById('app');
if (root) {
  const app = new AppController(root);
  void app.start();

  window.addEventListener('beforeunload', () => {
    app.dispose();
  });
}
