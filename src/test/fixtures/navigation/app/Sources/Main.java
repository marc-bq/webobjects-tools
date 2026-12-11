package app;

public class Main extends BasePage {
  protected User user;
  protected String greetingValue;
  protected Item currentItem;
  protected String pageTitle;
  protected String rowClass;

  public String greeting() {
    return "hi";
  }

  public boolean showDetails() {
    return true;
  }

  public java.util.List<Item> items() {
    return null;
  }

  public void save() {
  }

  public String getSessionName() {
    return "WOLips";
  }
}
